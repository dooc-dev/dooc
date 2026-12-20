class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.50"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.50/dooc-darwin-arm64.tar.gz"
      sha256 "929e92a7a475971620f5225591631ea1f200db6e64576a16a888e9d09407c945"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.50/dooc-darwin-x64.tar.gz"
      sha256 "daad34236de7e147d2471ff322e26e9ade61a4f1f81b3ae65dd6c6a28189fbaa"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.50/dooc-linux-arm64.tar.gz"
      sha256 "d1a12b86cace8041bc3eaa53dedd3ba2192f5ddc9b4e43ee9f2cafd2f055baf4"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.50/dooc-linux-x64.tar.gz"
      sha256 "e5a175f712e07f6d84bd6e94cd33333d450dab9135df622c77381dec11ce89fe"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
