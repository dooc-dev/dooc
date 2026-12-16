class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.43"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.43/dooc-darwin-arm64.tar.gz"
      sha256 "17d2d137c6ca7c59a5458a1099d2c792f818091198fc61ad884b39d8c4c4726a"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.43/dooc-darwin-x64.tar.gz"
      sha256 "3e361523ab214450a8ca6620e196f0f3b01451c37f2151dc92853fb461455cb6"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.43/dooc-linux-arm64.tar.gz"
      sha256 "3eff5f0e402af95a238addcaafd66bb337bff10f904cde90c86170e7f5707530"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.43/dooc-linux-x64.tar.gz"
      sha256 "9178c1340b17c03a868a22c02394bbb4b2ed18bfc21159d9286e191031e27731"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
