class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.56"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.56/dooc-darwin-arm64.tar.gz"
      sha256 "9b2020758532a348f67cdbc295d509706c2d653a350617699fc35ddb7aee7279"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.56/dooc-darwin-x64.tar.gz"
      sha256 "600530efbf1089848c74a491581db5864ee83d9141ca61a49d2df6abe727789f"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.56/dooc-linux-arm64.tar.gz"
      sha256 "6acd29431fe0c1f4339c9afd58ce4726802456b403139441fa9320c944d15bcf"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.56/dooc-linux-x64.tar.gz"
      sha256 "ad2cc36be96be78dcad33740f44fcbbbfc561e092a6a6e76b942bf65d726b471"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
